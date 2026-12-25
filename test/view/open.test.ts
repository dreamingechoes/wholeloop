// Writing the page must work wherever wl runs, and opening it must never fail or surprise anyone.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { noScreen, openInBrowser } from '../../src/shared/browser.js'
import { HEADLESS } from '../../src/shared/headless.js'
import { appendEvent, registerRepo } from '../../src/state/store.js'
import { viewCommand } from '../../src/view/command.js'
import type { PageData } from '../../src/view/page/model.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { recorded } from '../log/log-fixture.js'
import { planned, RECORDED, record } from './view-fixture.js'

let f: ReturnType<typeof recorded>
beforeAll(() => {
  f = recorded()
})

const PERSON = { DISPLAY: ':0', SSH_CONNECTION: '', SSH_TTY: '' }
/** A browser that writes down what it was asked to open. Both systems call it by their own name. */
function browser(end = 'exit 0') {
  const bin = tempDir()
  const opened = join(bin, 'opened')
  for (const name of ['open', 'xdg-open'])
    writeExecutable(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$@" >> "$OPENED"\n${end}\n`)
  return { bin, opened, read: () => (existsSync(opened) ? readFileSync(opened, 'utf8') : '') }
}

const WAITING =
  RECORDED.find(({ name }) => name === 'a question of an unattended run')?.events ?? []

function here(end?: string) {
  const store = tempDir()
  record({ store, repo: f.repo }, { events: WAITING })
  const own = browser(end)
  const env = { WHOLELOOP_HOME: store, PATH: `${own.bin}:/usr/bin:/bin`, OPENED: own.opened }
  const view = async (args: string[] = [], extra: NodeJS.ProcessEnv = {}, cwd = f.repo) => {
    const io = memoryIo(cwd, { ...process.env, ...env, ...PERSON, ...extra })
    const code = await viewCommand.run(args, io)
    return { code, out: io.stdout.join('\n') }
  }
  const file = join(store, 'view', 'index.html')
  const data = (): PageData =>
    JSON.parse(/id="data">(.*)<\/script>\n/.exec(readFileSync(file, 'utf8'))?.[1] ?? '')
  return { store, file, view, data, opened: own.read }
}

it('writes the page for its owner alone and opens it', async () => {
  const { file, view, opened, data, store } = here()
  const { code, out } = await view()
  expect(code).toBe(0)
  expect(out).toMatch(
    /^1 thing needs you in 1 project\. Read at \d\d:\d\d\.\nPage: file:\/\/\/.*\/view\/index\.html$/,
  )
  expect(opened()).toBe(`${file}\n`)
  expect(data().work.map(({ slug }) => slug)).toEqual(['trim-names'])
  expect(data().start).toBeUndefined()
  expect(statSync(file).mode & 0o777).toBe(0o600)
  expect(statSync(join(store, 'view')).mode & 0o777).toBe(0o700)
  await view()
  expect(readdirSync(join(store, 'view')).filter((name) => name.endsWith('.tmp'))).toEqual([])
})

it.each([
  ['--no-open', ['--no-open'], {}, undefined],
  [
    'a remote session',
    [],
    { SSH_CONNECTION: '192.0.2.1 1 192.0.2.2 22' },
    'this session is remote',
  ],
  ['a turn without a person', [], { [HEADLESS]: 'run' }, 'nobody watches this turn'],
  ['no browser', [], { PATH: '/nowhere' }, 'is not available'],
])('prints the address and ends well with %s', async (_, args, extra, why) => {
  const { file, view, opened } = here()
  const { code, out } = await view(args, extra)
  expect(code).toBe(0)
  expect(out).toContain('Page: file:///')
  expect(existsSync(file)).toBe(true)
  expect(opened()).toBe('')
  if (why) expect(out).toMatch(new RegExp(`It was not opened, because .*${why}\\.`))
  else expect(out).not.toContain('not opened')
})

it('ends well when the browser fails, and does not wait for one that stays open', async () => {
  const failing = here('exit 3')
  const { code, out } = await failing.view()
  expect(code).toBe(0)
  expect(out).toMatch(/It was not opened, because (xdg-)?open failed\./)
  const { bin, opened } = browser('sleep 5')
  const env = { ...PERSON, PATH: `${bin}:/usr/bin:/bin`, OPENED: opened }
  const before = Date.now()
  expect(await openInBrowser('/page', env, process.platform, 50)).toBeNull()
  expect(Date.now() - before).toBeLessThan(3000)
})

it.each([
  ['darwin', {}, null],
  ['linux', {}, 'there is no screen'],
  ['linux', { DISPLAY: ':0' }, null],
  ['linux', { WAYLAND_DISPLAY: 'wayland-0' }, null],
  ['darwin', { SSH_TTY: '/dev/ttys001' }, 'this session is remote'],
] as const)('knows whether %s with %j has a screen', (platform, env, expected) => {
  expect(noScreen(env, platform)).toBe(expected)
})

it('starts at the work that is named, in the project of this folder first', async () => {
  const { store, view, data } = here()
  const other = tempRepo()
  registerRepo(store, other, null)
  appendEvent(store, 'other-a1b2c3', other, planned)
  await view(['trim-names', '--no-open'])
  const start = data().start
  await view(['trim-names', '--no-open'], {}, other)
  expect(new Set([start, data().start])).toEqual(new Set(data().work.map(({ run }) => run)))
  await expect(view(['nothing'])).rejects.toThrow('No work is named nothing.')
})

it.each([[['a', 'b']], [['a', '--json']], [['--no-open', '--json']]])(
  'refuses %j',
  async (args) => {
    const { view, file } = here()
    await expect(view(args)).rejects.toMatchObject({ code: 2 })
    expect(existsSync(file)).toBe(false)
  },
)
