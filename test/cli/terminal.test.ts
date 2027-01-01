// Who gets the look of a terminal, and what is left of it in a real one (#488).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { helpText, run } from '../../src/cli/run.js'
import { appendEvent } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { inTerminal, screen, withoutColour, withoutGlobNotice } from '../helpers/terminal.js'

/** The first folder of PATH, where the parents of wl are a shell and nothing else. */
function parents(name = 'zsh'): string {
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), `#!/bin/sh\necho "1 ${name}"\n`)
  return bin
}

let repo: string
let store: string
let env: NodeJS.ProcessEnv
beforeAll(() => {
  const checks = { lint: 'exit 0', slow: 'sleep 1.8', broken: 'sleep 1.8; exit 1' }
  repo = tempRepo({ 'readme.md': 'Titles.\n', 'package.json': JSON.stringify({ scripts: checks }) })
  store = tempDir()
  const own = isolatedClientEnv()
  env = {
    ...own,
    PATH: [parents(), own.PATH].join(delimiter),
    WHOLELOOP_HOME: store,
    TERM: 'xterm',
    NO_COLOR: '',
  }
  // It stopped hours ago. Its age in seconds would change between two commands.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 2.5 * 60 * 60 * 1000 })
  appendEvent(store, 'login-page', repo, {
    type: 'plan.started',
    slug: 'login-page',
    workType: 'feat',
  })
  appendEvent(store, 'login-page', repo, {
    type: 'headless.started',
    client: 'opencode',
    model: null,
  })
  appendEvent(store, 'login-page', repo, {
    type: 'headless.stopped',
    stop: {
      reason: 'limit',
      step: 'plan',
      message: 'The run is out of tokens.',
      next: 'wl run login-page',
    },
  })
  vi.useRealTimers()
})

async function wl(args: string[], extra: NodeJS.ProcessEnv = {}, terminal = true, cwd = repo) {
  const io = { ...memoryIo(cwd, { ...env, ...extra }), terminal, columns: () => 60 }
  const code = await run(args, io)
  return { code, out: io.stdout.join('\n') }
}

describe('the plain text', () => {
  const commands = [
    [],
    ['--help'],
    ['status'],
    ['next'],
    ['config', 'show', '--all'],
    ['check', '--list'],
  ]
  const personal = () => {
    const home = tempDir()
    writeFileSync(join(home, 'config.json'), '{"terminal":"plain"}')
    return home
  }
  it.each<[string, () => NodeJS.ProcessEnv, string[]?, boolean?]>([
    ['a client session', () => ({ CLAUDE_CODE_SESSION_ID: 'fixture' })],
    [
      'a client among the parents',
      () => ({ PATH: [parents('opencode'), env.PATH].join(delimiter) }),
    ],
    [
      'a headless turn',
      () => ({ WHOLELOOP_HEADLESS: 'login-page', WHOLELOOP_HEADLESS_STEP: 'plan' }),
    ],
    ['a pipe', () => ({}), [], false],
    ['--json', () => ({}), ['--json']],
    ['NO_COLOR', () => ({ NO_COLOR: '1' })],
    ['TERM=dumb', () => ({ TERM: 'dumb' })],
    ['terminal plain', () => ({ WHOLELOOP_HOME: personal() })],
  ])('is what %s gets, byte by byte', async (_name, extra, flags = [], terminal = true) => {
    const variables = extra()
    for (const args of commands) {
      const command = [...args, ...flags]
      const plain = await wl(command, variables, false)
      expect(await wl(command, variables, terminal)).toEqual(plain)
      expect(withoutColour(plain.out)).toBe(plain.out)
    }
  })
})

describe('the terminal setting', () => {
  it('is personal, and works outside a repository', async () => {
    const own = { WHOLELOOP_HOME: tempDir() }
    const outside = tempDir()
    expect((await wl(['--help'], own, true, outside)).out).toContain('\x1b[1m')
    expect((await wl(['config', 'set', 'terminal', 'plain'], own, true, outside)).code).toBe(0)
    expect((await wl(['--help'], own, true, outside)).out).toBe(helpText())
    expect((await wl(['config', 'show'], own)).out).toMatch(
      /terminal +plain +\(your settings for every repository\)/,
    )
    expect((await wl(['config', 'set', 'terminal', 'rich'], own)).code).toBe(0)
    expect((await wl(['--help'], own)).out).toContain('\x1b[1m')
  })

  it.each([
    [['terminal', 'plain', '--shared'], 2],
    [['terminal', 'loud'], 3],
  ])('refuses %j', async (args, code) => {
    const own = { WHOLELOOP_HOME: tempDir() }
    expect((await wl(['config', 'set', ...args], own)).code).toBe(code)
  })
})

describe('wl alone', () => {
  it('says what waits for the person, and the next command', async () => {
    const { code, out } = await wl([])
    expect(code).toBe(0)
    expect(out).toContain('\x1b[33mStopped by a refusal, a limit or an error\x1b[39m')
    expect(withoutColour(out)).toMatch(/login-page +planning/)
    expect(withoutColour(out)).toContain('wl status shows all the work')
  })

  it('prints the help outside a repository', async () => {
    const { out } = await wl([], {}, true, tempDir())
    expect(withoutColour(out).replace(/\s+/g, ' ')).toBe(helpText().replace(/\s+/g, ' '))
  })
})

describe('a real terminal', () => {
  const binary = `${JSON.stringify(process.execPath)} ${JSON.stringify(resolve('dist/wl.mjs'))}`
  const shown = (columns: number, args: string, seen?: (output: string) => void, before = '') =>
    inTerminal(`${before}exec ${binary} ${args}`, {
      columns,
      cwd: repo,
      env,
      ...(seen ? { seen } : {}),
    })
  const checked = (name: string) => {
    const cwd = tempRepo({ 'readme.md': 'Titles.\n' })
    mkdirSync(join(cwd, '.wholeloop'))
    const checks = [
      { name: 'lint', command: 'true' },
      { name: 'slow', command: `sleep 1.8; ${name}` },
    ]
    writeFileSync(join(cwd, '.wholeloop', 'config.json'), JSON.stringify({ schema: 1, checks }))
    return cwd
  }

  it('breaks the lines at its width', async () => {
    const { code, output } = await shown(60, '--help')
    expect(code).toBe(0)
    expect(output).toContain('\x1b[1m')
    expect(screen(output).filter((line) => line.length > 60)).toEqual([])
  })

  it.concurrent.each([
    ['ends', 'true', 0],
    ['fails', 'false', 1],
  ])('shows a slow check while it runs, and nothing of it when it %s', async (_name, end, exit) => {
    const { code, output } = await inTerminal(`exec ${binary} check`, {
      columns: 80,
      cwd: checked(end),
      env,
    })
    expect(withoutColour(output)).toMatch(/· slow +1s/)
    expect(code).toBe(exit)
    const left = screen(output).join('\n')
    expect(left).not.toContain('·')
    expect(left.match(/slow/g)).toHaveLength(1)
    expect(output).not.toContain('\x1b[?25')
  })

  it.concurrent('leaves nothing when it is interrupted', async () => {
    const cwd = checked('true')
    const pid = join(tempDir(), 'pid')
    let sent = false
    const { code, output } = await inTerminal(`echo $$ > ${pid}; exec ${binary} check`, {
      columns: 80,
      cwd,
      env,
      seen(text) {
        if (sent || !withoutColour(text).includes('· slow')) return
        sent = true
        process.kill(Number(readFileSync(pid, 'utf8')), 'SIGINT')
      },
    })
    expect(sent).toBe(true)
    expect(code).not.toBe(0)
    expect(screen(withoutGlobNotice(output)).join('').replace('^D', '').trim()).toBe('')
  })
})
